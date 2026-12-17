import type { KoochIconCategory } from "@/components/KoochIcon";
import type { KoochSvgIconSize } from "@/components/KoochSvgIcon";

export const categoryLabels: Record<KoochIconCategory, string> = {
  actions: "عملیات", controls: "کنترل‌ها", navigation: "ناوبری", status: "وضعیت", files: "فایل‌ها",
};
export const sizes: Record<KoochSvgIconSize, number> = { xs: 12, sm: 16, md: 20, lg: 24, xl: 32 };
