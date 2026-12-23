"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { KoochButton } from "@/components/KoochButton";
import { KoochSwitch } from "@/components/KoochSwitch";
import { KoochField, KoochInput, KoochSelect } from "@/components/KoochFormControls";
import { KoochIcon, koochIconRegistry, type KoochIconName } from "@/components/KoochIcon";
import type { KoochSvgIconSize } from "@/components/KoochSvgIcon";
import type { IconGalleryPurposeData } from "./icon-gallery-data";
import { categoryLabels, sizes, previewColors as colors } from "./icon-gallery-options";
import { IconImportDialog } from "./IconImportDialog";
import { IconEditDialog } from "./IconEditDialog";
import { IconReplacementDialog } from "./IconReplacementDialog";
import { IconDeleteDialog } from "./IconDeleteDialog";
import disclosureStyles from "@/components/KoochDisclosure.module.css";

const actionClassName = "min-w-0 w-full !px-1.5 [@media(pointer:coarse)]:min-h-11";

export function IconGallerySurface({ purposes, unavailable, folderPaths = {} }: IconGalleryPurposeData) {
  const router = useRouter();
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [size, setSize] = useState<KoochSvgIconSize>("lg");
  const [color, setColor] = useState<keyof typeof colors>("primary");
  const [theme, setTheme] = useState("light");
  const [direction, setDirection] = useState("rtl");
  const [drawPreview, setDrawPreview] = useState(false);
  const [animationDuration, setAnimationDuration] = useState(640);
  const [copying, setCopying] = useState<KoochIconName | null>(null);
  const [feedback, setFeedback] = useState("");
  const copyPending = useRef(false);
  const folderPending = useRef(false);
  const [folderBusy, setFolderBusy] = useState(false);
  const entries = Object.entries(koochIconRegistry) as [KoochIconName, (typeof koochIconRegistry)[KoochIconName]][];
  const categories = [...new Set(entries.map(([, icon]) => icon.category))];
  const search = query.trim().toLocaleLowerCase();
  const visible = entries.filter(([name, icon]) => (category === "all" || category === icon.category) &&
    [name, icon.src, icon.category, categoryLabels[icon.category], purposes[name] ?? ""].some(value => value.toLocaleLowerCase().includes(search)));
  const example = (name: KoochIconName) => `<KoochIcon name="${name}" size="${size}"${drawPreview ? ` animation="draw" animationDuration={${animationDuration}}` : ""} className="${colors[color].className}" />`;

  async function copy(name: KoochIconName) {
    if (copyPending.current) return;
    copyPending.current = true; setCopying(name); setFeedback("");
    try { await navigator.clipboard.writeText(example(name)); setFeedback(`نمونهٔ ${name} کپی شد.`); }
    catch { setFeedback("کپی ممکن نیست؛ نمونه را دستی انتخاب و کپی کنید."); }
    finally { copyPending.current = false; setCopying(null); }
  }

  async function accessFolder(name: KoochIconName, action: "copy" | "open") {
    if (folderPending.current || !folderPaths[name]) return;
    folderPending.current = true; setFolderBusy(true); setFeedback("");
    try {
      const response = await fetch("/dev/icons/folder", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Kooch-Icon-Import": "1" },
        body: JSON.stringify({ action, name }),
      });
      const result = await response.json() as { folderPath?: string; opened?: boolean; error?: string };
      if (!response.ok || !result.folderPath) { setFeedback(result.error || "مسیر پوشه در دسترس نیست."); return; }
      if (action === "open" && result.opened) { setFeedback("درخواست باز کردن پوشه ارسال شد."); return; }
      await navigator.clipboard.writeText(result.folderPath);
      setFeedback(action === "open" ? "باز کردن پوشه ممکن نشد؛ آدرس پوشه کپی شد." : "آدرس پوشه کپی شد");
    } catch {
      setFeedback("عملیات انجام نشد؛ دسترسی کلیپ‌بورد و محیط محلی را بررسی کنید.");
    } finally { folderPending.current = false; setFolderBusy(false); }
  }

  return <main dir="rtl" className={`${theme === "dark" ? "dark " : ""}min-h-screen bg-background px-4 py-6 text-foreground sm:px-8`}>
    <div className="mx-auto grid max-w-screen-2xl gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-1">
        <h1 className="text-xl font-bold sm:text-2xl">گالری آیکون‌ها</h1>
        <p className="text-sm text-muted-foreground">پیش‌نمایش توسعه؛ انتخاب‌ها فقط ظاهر این صفحه را تغییر می‌دهند.</p>
        </div>
        <KoochButton type="button" size="sm" className="w-fit" icon={<KoochIcon name="plus" size="sm" />} onClick={() => setImportOpen(true)}>افزودن آیکون</KoochButton>
      </header>
      <fieldset className="grid min-w-0 gap-3 rounded-lg border border-border bg-card p-3 sm:grid-cols-3 xl:grid-cols-7">
        <legend className="px-2 text-sm font-medium">جست‌وجو و پیش‌نمایش</legend>
        <KoochField label="جست‌وجوی آیکون" className="sm:col-span-2">
          <KoochInput type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="نام، فایل یا کاربرد" />
        </KoochField>
        <KoochField label="دسته‌بندی"><KoochSelect value={category} onChange={event => setCategory(event.target.value)}>
          <option value="all">همهٔ دسته‌ها</option>
          {categories.map(value => <option key={value} value={value}>{categoryLabels[value]}</option>)}
        </KoochSelect></KoochField>
        <KoochField label="اندازه"><KoochSelect value={size} onChange={event => setSize(event.target.value as KoochSvgIconSize)}>
          {Object.entries(sizes).map(([value, pixels]) => <option key={value} value={value}>{pixels.toLocaleString("fa-IR")} پیکسل ({value})</option>)}
        </KoochSelect></KoochField>
        <KoochField label="رنگ معنایی"><KoochSelect value={color} onChange={event => setColor(event.target.value as keyof typeof colors)}>
          {Object.entries(colors).map(([value, option]) => <option key={value} value={value}>{option.label}</option>)}
        </KoochSelect></KoochField>
        <KoochField label="پوسته"><KoochSelect value={theme} onChange={event => setTheme(event.target.value)}>
          <option value="light">روشن</option><option value="dark">تیره</option>
        </KoochSelect></KoochField>
        <KoochField label="جهت پیش‌نمایش"><KoochSelect value={direction} onChange={event => setDirection(event.target.value)}>
          <option value="rtl">راست به چپ (RTL)</option><option value="ltr">چپ به راست (LTR)</option>
        </KoochSelect></KoochField>
        <KoochSwitch label="پیش‌نمایش رسم آیکون" checked={drawPreview} onChange={event => setDrawPreview(event.target.checked)} />
        <KoochField label={`مدت انیمیشن: ${animationDuration.toLocaleString("fa-IR")} میلی‌ثانیه`}>
          <KoochInput type="range" min={200} max={1500} step={10} value={animationDuration} disabled={!drawPreview}
            onChange={event => setAnimationDuration(Number(event.target.value))} />
        </KoochField>
      </fieldset>
      {unavailable && <p role="status" className="text-sm text-warning">توضیحات کاربرد در دسترس نیست؛ خود آیکون‌ها از رجیستری نمایش داده می‌شوند.</p>}
      <p role="status" className="text-sm text-muted-foreground">{visible.length.toLocaleString("fa-IR")} از {entries.length.toLocaleString("fa-IR")} آیکون</p>
      {feedback && <p role="status" className="text-sm">{feedback}</p>}
      <section aria-label="پیش‌نمایش آیکون‌ها" dir={direction} className="grid min-w-0 gap-5">
        {categories.map(group => {
          const members = visible.filter(([, icon]) => icon.category === group);
          if (!members.length) return null;
          return <section key={group} aria-label={`دستهٔ ${categoryLabels[group]}`} className="grid min-w-0 gap-2">
            <h2 dir="rtl" className="flex items-center gap-2 text-sm font-medium">{categoryLabels[group]}<span className="text-xs font-normal text-muted-foreground">{members.length.toLocaleString("fa-IR")}</span></h2>
            <div className="grid min-w-0 grid-cols-2 items-start gap-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 2xl:grid-cols-8">
              {members.map(([name, icon]) => <article key={name} aria-label={`آیکون ${name}`} className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-card p-3">
                <div data-icon-preview data-kooch-icon-draw-trigger={drawPreview ? "" : undefined}
                  tabIndex={drawPreview ? 0 : undefined} role="group" aria-label={`پیش‌نمایش ${name}`}
                  className="relative grid h-16 w-full shrink-0 place-items-center rounded bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                  <KoochIcon name={name} size={size} animation={drawPreview ? "draw" : "none"} animationDuration={animationDuration}
                    style={{ width: sizes[size], height: sizes[size] }} className={colors[color].className} />
                  <details className="absolute end-0 top-0 z-10" onKeyDown={event => {
                    if (event.key === "Escape") {
                      event.preventDefault(); event.stopPropagation(); event.currentTarget.open = false;
                      event.currentTarget.querySelector("summary")?.focus();
                    }
                  }}>
                    <summary aria-label={`عملیات ${name}`} className="grid h-8 w-8 cursor-pointer list-none place-items-center rounded text-lg text-muted-foreground hover:bg-background focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">⋮</summary>
                    <div dir="rtl" className="absolute end-0 top-full w-48 rounded-lg border border-border bg-card p-1 shadow-md">
                      {(["copy", "open"] as const).map(action => <KoochButton key={action} type="button" size="sm" variant="ghost" className="w-full"
                        disabled={!folderPaths[name] || folderBusy} onClick={event => {
                          const menu = event.currentTarget.closest("details");
                          if (menu) { menu.open = false; menu.querySelector("summary")?.focus(); }
                          void accessFolder(name, action);
                        }}>{action === "copy" ? "کپی آدرس پوشه" : "باز کردن پوشه"}</KoochButton>)}
                    </div>
                  </details>
                </div>
                <h3 dir="ltr" title={name} className="line-clamp-2 h-10 break-all text-center text-sm font-medium leading-5">{name}</h3>
                <div dir="rtl" className="grid grid-cols-2 gap-1">
                  <KoochButton type="button" size="sm" variant="outline" className={actionClassName} aria-label={`کپی نمونهٔ ${name}`}
                    loading={copying === name} disabled={copying !== null} onClick={() => void copy(name)}>کپی</KoochButton>
                  <KoochButton type="button" size="sm" variant="outline" className={actionClassName} aria-label={`ویرایش ${name}`} onClick={() => setEditing(name)}>ویرایش</KoochButton>
                  <KoochButton type="button" size="sm" variant="outline" className={actionClassName} aria-label={`فایل آیکون ${name}`} title="جایگزینی / بازگردانی" onClick={() => setReplacing(name)}>فایل</KoochButton>
                  <KoochButton type="button" size="sm" variant="ghost" className={`${actionClassName} text-destructive`} aria-label={`حذف آیکون ${name}`} onClick={() => setDeleting(name)}>حذف</KoochButton>
                </div>
                <details dir="rtl" className={`${disclosureStyles.animated} min-w-0 border-t border-border`}>
                  <summary aria-label={`جزئیات ${name}`} className="cursor-pointer rounded py-2 text-xs text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-11">جزئیات</summary>
                  <div className="grid min-w-0 gap-2 pb-1">
                    <p dir="ltr" className="break-all text-xs text-muted-foreground">{icon.src.split("/").at(-1)}</p>
                    <p dir="rtl" className="text-xs text-muted-foreground">{categoryLabels[icon.category]} · {"mirrorInRtl" in icon && icon.mirrorInRtl ? "آینه‌سازی در RTL" : "جهت ثابت"}</p>
                    <p dir="auto" className="break-words text-xs leading-5">{purposes[name] || "کاربرد این آیکون هنوز مستند نشده است."}</p>
                    <code dir="ltr" className="select-text break-all text-xs leading-5 text-muted-foreground">{example(name)}</code>
                  </div>
                </details>
              </article>)}
            </div>
          </section>;
        })}
        {!visible.length && <p className="py-6 text-sm text-muted-foreground">آیکونی مطابق جست‌وجو پیدا نشد.</p>}
      </section>
    </div>
    <IconImportDialog open={importOpen} onOpenChange={setImportOpen} dark={theme === "dark"} onImported={() => { setFeedback("آیکون‌ها وارد شدند؛ گالری به‌روزرسانی شد."); router.refresh(); }} />
    <IconEditDialog name={editing} onClose={() => setEditing(null)} dark={theme === "dark"} onSaved={() => { setFeedback("تغییرات آیکون اعمال شد."); router.refresh(); }} />
    <IconReplacementDialog name={replacing} onClose={() => setReplacing(null)} dark={theme === "dark"} onSaved={() => { setFeedback("نگاشت فایل آیکون به‌روزرسانی شد."); router.refresh(); }} />
    <IconDeleteDialog name={deleting} onClose={() => setDeleting(null)} dark={theme === "dark"} onChanged={() => { setFeedback("عملیات حذف تأییدشده اعمال شد."); router.refresh(); }} />
  </main>;
}
