import type { KoochIconCategory } from "@/components/KoochIcon";
import type { KoochSvgIconSize } from "@/components/KoochSvgIcon";

export const categoryLabels: Record<KoochIconCategory, string> = {
  actions: "عملیات", controls: "کنترل‌ها", navigation: "ناوبری", status: "وضعیت", files: "فایل‌ها",
};
export const sizes: Record<KoochSvgIconSize, number> = { xs: 12, sm: 16, md: 20, lg: 24, xl: 32 };
export const previewColors = {
  foreground: { label: "متن", className: "text-foreground" }, primary: { label: "اصلی", className: "text-primary" },
  muted: { label: "کم‌رنگ", className: "text-muted-foreground" }, success: { label: "موفقیت", className: "text-[var(--theme-success)]" },
  warning: { label: "هشدار", className: "text-warning" }, danger: { label: "خطر", className: "text-destructive" },
};
