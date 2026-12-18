"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { KoochButton } from "@/components/KoochButton";
import { KoochField, KoochInput, KoochSelect } from "@/components/KoochFormControls";
import { KoochIcon, koochIconRegistry, type KoochIconName } from "@/components/KoochIcon";
import type { KoochSvgIconSize } from "@/components/KoochSvgIcon";
import type { IconGalleryPurposeData } from "./icon-gallery-data";
import { categoryLabels, sizes, previewColors as colors } from "./icon-gallery-options";
import { IconImportDialog } from "./IconImportDialog";
import { IconEditDialog } from "./IconEditDialog";
import { IconReplacementDialog } from "./IconReplacementDialog";
import { IconDeleteDialog } from "./IconDeleteDialog";

export function IconGallerySurface({ purposes, unavailable }: IconGalleryPurposeData) {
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
  const [copying, setCopying] = useState<KoochIconName | null>(null);
  const [feedback, setFeedback] = useState("");
  const copyPending = useRef(false);
  const entries = Object.entries(koochIconRegistry) as [KoochIconName, (typeof koochIconRegistry)[KoochIconName]][];
  const categories = [...new Set(entries.map(([, icon]) => icon.category))];
  const search = query.trim().toLocaleLowerCase();
  const visible = entries.filter(([name, icon]) => (category === "all" || category === icon.category) &&
    [name, icon.src, icon.category, categoryLabels[icon.category], purposes[name] ?? ""].some(value => value.toLocaleLowerCase().includes(search)));
  const example = (name: KoochIconName) => `<KoochIcon name="${name}" size="${size}" className="${colors[color].className}" />`;

  async function copy(name: KoochIconName) {
    if (copyPending.current) return;
    copyPending.current = true; setCopying(name); setFeedback("");
    try { await navigator.clipboard.writeText(example(name)); setFeedback(`نمونهٔ ${name} کپی شد.`); }
    catch { setFeedback("کپی ممکن نیست؛ نمونه را دستی انتخاب و کپی کنید."); }
    finally { copyPending.current = false; setCopying(null); }
  }

  return <main dir="rtl" className={`${theme === "dark" ? "dark " : ""}min-h-screen bg-background px-4 py-6 text-foreground sm:px-8`}>
    <div className="mx-auto grid max-w-7xl gap-6">
      <header className="grid gap-2">
        <h1 className="text-xl font-bold sm:text-2xl">گالری آیکون‌ها</h1>
        <p className="text-sm text-muted-foreground">پیش‌نمایش توسعه؛ انتخاب‌ها فقط ظاهر این صفحه را تغییر می‌دهند.</p>
        <KoochButton type="button" className="w-fit" icon={<KoochIcon name="plus" size="sm" />} onClick={() => setImportOpen(true)}>افزودن آیکون</KoochButton>
      </header>
      <fieldset className="grid min-w-0 gap-4 rounded-lg border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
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
      </fieldset>
      {unavailable && <p role="status" className="text-sm text-warning">توضیحات کاربرد در دسترس نیست؛ خود آیکون‌ها از رجیستری نمایش داده می‌شوند.</p>}
      <p role="status" className="text-sm text-muted-foreground">{visible.length.toLocaleString("fa-IR")} از {entries.length.toLocaleString("fa-IR")} آیکون</p>
      {feedback && <p role="status" className="text-sm">{feedback}</p>}
      <section aria-label="پیش‌نمایش آیکون‌ها" dir={direction} className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {visible.map(([name, icon]) => <article key={name} aria-label={`آیکون ${name}`} className="grid min-w-0 content-start gap-3 rounded-lg border border-border bg-card p-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-muted">
              <KoochIcon name={name} size={size} className={colors[color].className} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 dir="ltr" className="break-all text-sm font-semibold">{name}</h2>
              <p dir="ltr" className="break-all text-xs text-muted-foreground">{icon.src.split("/").at(-1)}</p>
            </div>
          </div>
          <p dir="rtl" className="text-xs text-muted-foreground">{categoryLabels[icon.category]} · {"mirrorInRtl" in icon && icon.mirrorInRtl ? "آینه‌سازی در RTL" : "جهت ثابت"}</p>
          <p dir="auto" className="text-sm leading-6">{purposes[name] || "کاربرد این آیکون هنوز مستند نشده است."}</p>
          <code dir="ltr" className="select-text break-all text-xs leading-5 text-muted-foreground">{example(name)}</code>
          <KoochButton type="button" size="sm" variant="outline" className="w-fit" aria-label={`کپی نمونهٔ ${name}`}
            icon={<KoochIcon name="copy" size="sm" />} loading={copying === name} disabled={copying !== null} onClick={() => void copy(name)}>کپی نمونه</KoochButton>
          <KoochButton type="button" size="sm" variant="outline" className="w-fit" aria-label={`ویرایش ${name}`} icon={<KoochIcon name="edit" size="sm" />} onClick={() => setEditing(name)}>ویرایش</KoochButton>
          <KoochButton type="button" size="sm" variant="outline" className="w-fit" aria-label={`فایل آیکون ${name}`} onClick={() => setReplacing(name)}>جایگزینی / بازگردانی</KoochButton>
          <KoochButton type="button" size="sm" variant="ghost" className="w-fit text-destructive" aria-label={`حذف آیکون ${name}`} icon={<KoochIcon name="delete" size="sm" />} onClick={() => setDeleting(name)}>بررسی حذف</KoochButton>
        </article>)}
        {!visible.length && <p className="py-6 text-sm text-muted-foreground">آیکونی مطابق جست‌وجو پیدا نشد.</p>}
      </section>
    </div>
    <IconImportDialog open={importOpen} onOpenChange={setImportOpen} dark={theme === "dark"} onImported={() => { setFeedback("آیکون‌ها وارد شدند؛ گالری به‌روزرسانی شد."); router.refresh(); }} />
    <IconEditDialog name={editing} onClose={() => setEditing(null)} dark={theme === "dark"} onSaved={() => { setFeedback("تغییرات آیکون اعمال شد."); router.refresh(); }} />
    <IconReplacementDialog name={replacing} onClose={() => setReplacing(null)} dark={theme === "dark"} onSaved={() => { setFeedback("نگاشت فایل آیکون به‌روزرسانی شد."); router.refresh(); }} />
    <IconDeleteDialog name={deleting} onClose={() => setDeleting(null)} dark={theme === "dark"} onChanged={() => { setFeedback("عملیات حذف تأییدشده اعمال شد."); router.refresh(); }} />
  </main>;
}
