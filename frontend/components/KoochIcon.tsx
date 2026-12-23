import { KoochSvgIcon, type KoochSvgIconProps } from "./KoochSvgIcon";
import { KoochAsyncDrawIcon } from "./KoochAsyncDrawIcon";

export type KoochIconCategory = "actions" | "controls" | "navigation" | "status" | "files";

type KoochIconDefinition = {
  src: string;
  category: KoochIconCategory;
  mirrorInRtl?: boolean;
};

// Canonical semantic registry. Existing names, paths and direction defaults stay stable.
export const koochIconRegistry = {
  calendar: { src: "/svgs/calendar-2.svg", category: "controls" },
  edit: { src: "/svgs/edit.svg", category: "actions" },
  reset: { src: "/svgs/repeat-3.svg", category: "actions" },
  delete: { src: "/svgs/trash-alt.svg", category: "actions" },
  listl: { src: "/svgs/list-l.svg", category: "controls" },
  editl: { src: "/svgs/edit-l.svg", category: "actions" },
  deletel: { src: "/svgs/trash-alt-l.svg", category: "actions" },
  capacity: { src: "/svgs/bed-bunk.svg", category: "status" },
  price: { src: "/svgs/tags.svg", category: "status" },
  audit: { src: "/svgs/list.svg", category: "navigation" },
  suspend: { src: "/svgs/ban.svg", category: "actions" },
  view: { src: "/svgs/eye.svg", category: "actions" },
  plus: { src: "/svgs/plus-circle.svg", category: "controls" },
  minus: { src: "/svgs/minus-circle.svg", category: "controls" },
  notification: { src: "/svgs/bell-l.svg", category: "navigation" },
  logout: { src: "/svgs/left-from-bracket-l.svg", category: "navigation" },
  account: { src: "/svgs/user-circle-l.svg", category: "navigation" },
  menu: { src: "/svgs/sidebar-flip-l.svg", category: "navigation" },
  close: { src: "/svgs/x-l.svg", category: "controls" },
  home: { src: "/svgs/house-l.svg", category: "navigation" },
  messages: { src: "/svgs/message-l.svg", category: "navigation" },
  dark: { src: "/svgs/moon-cloud-l.svg", category: "controls" },
  light: { src: "/svgs/sun-alt-l.svg", category: "controls" },
  search: { src: "/svgs/search-l.svg", category: "controls" },
  warning: { src: "/svgs/alert.svg", category: "status" },
  info: { src: "/svgs/info.svg", category: "status" },
  success: { src: "/svgs/success.svg", category: "status" },
  error: { src: "/svgs/error.svg", category: "status" },
  undo: { src: "/svgs/arrow-u-turn-up-left.svg", category: "actions", mirrorInRtl: true },
  redo: { src: "/svgs/arrow-u-turn-up-right.svg", category: "actions", mirrorInRtl: true },
  rotateLeft: { src: "/svgs/arrow-rotate-left.svg", category: "actions" },
  rotateRight: { src: "/svgs/arrow-rotate-forward.svg", category: "actions" },
  previous: { src: "/svgs/arrow-square-left.svg", category: "navigation", mirrorInRtl: true },
  next: { src: "/svgs/arrow-square-right.svg", category: "navigation", mirrorInRtl: true },
  arrowLeft: { src: "/svgs/long-arrow-left.svg", category: "navigation" },
  arrowRight: { src: "/svgs/long-arrow-right.svg", category: "navigation" },
  quickAction: { src: "/svgs/bolt.svg", category: "actions" },
  selectChecked: { src: "/svgs/check-square.svg", category: "controls" },
  check: { src: "/svgs/check.svg", category: "status" },
  complete: { src: "/svgs/circle-check.svg", category: "status" },
  collapse: { src: "/svgs/compress.svg", category: "controls" },
  expand: { src: "/svgs/expand-alt.svg", category: "controls" },
  copy: { src: "/svgs/copy.svg", category: "actions" },
  download: { src: "/svgs/download.svg", category: "files" },
  erase: { src: "/svgs/eraser.svg", category: "actions" },
  externalLink: { src: "/svgs/external-link.svg", category: "navigation" },
  hide: { src: "/svgs/eye-slash.svg", category: "actions" },
  clearFilters: { src: "/svgs/filter-slash.svg", category: "controls" },
  // Keep the approved existing history asset; the incoming same-name alternative conflicts.
  history: { src: "/svgs/history.svg", category: "navigation" },
  link: { src: "/svgs/link.svg", category: "actions" },
  lock: { src: "/svgs/lock-keyhole.svg", category: "actions" },
  unlock: { src: "/svgs/lock-open-alt.svg", category: "actions" },
  print: { src: "/svgs/print.svg", category: "files" },
  refresh: { src: "/svgs/refresh.svg", category: "actions" },
  save: { src: "/svgs/save.svg", category: "files" },
  sort: { src: "/svgs/sort-up-down.svg", category: "controls" },
  upload: { src: "/svgs/upload.svg", category: "files" },
  navLightAdministrators: { src: "/svgs/navigation/light/user-gear.svg", category: "navigation", mirrorInRtl: false },
  navLightAmenities: { src: "/svgs/navigation/light/concierge-bell.svg", category: "navigation", mirrorInRtl: false },
  navLightDashboard: { src: "/svgs/navigation/light/gauge-high.svg", category: "navigation", mirrorInRtl: false },
  navLightGuests: { src: "/svgs/navigation/light/user-group-simple.svg", category: "navigation", mirrorInRtl: false },
  navLightProperties: { src: "/svgs/navigation/light/hotel.svg", category: "navigation", mirrorInRtl: false },
  navLightPropertyMembers: { src: "/svgs/navigation/light/building-user.svg", category: "navigation", mirrorInRtl: false },
  navLightReviews: { src: "/svgs/navigation/light/comments-alt.svg", category: "navigation", mirrorInRtl: false },
  navLightSiteSettings: { src: "/svgs/navigation/light/gear-complex-code.svg", category: "navigation", mirrorInRtl: false },
  navLightActivity: { src: "/svgs/navigation/light/history.svg", category: "navigation", mirrorInRtl: false },
  navLightBookingSettings: { src: "/svgs/navigation/light/folder-gear.svg", category: "navigation", mirrorInRtl: false },
  navLightPromotions: { src: "/svgs/navigation/light/gift-card.svg", category: "navigation", mirrorInRtl: false },
  navLightReports: { src: "/svgs/navigation/light/pie-chart.svg", category: "navigation", mirrorInRtl: false },
  navLightReservations: { src: "/svgs/navigation/light/calendar-circle-user.svg", category: "navigation", mirrorInRtl: false },
  navLightSettlements: { src: "/svgs/navigation/light/receipt.svg", category: "navigation", mirrorInRtl: false },
  navLightTasks: { src: "/svgs/navigation/light/tasks.svg", category: "navigation", mirrorInRtl: false },
  navLightWithdrawals: { src: "/svgs/navigation/light/money-bill-transfer.svg", category: "navigation", mirrorInRtl: false },
  navLightGifts: { src: "/svgs/navigation/light/gifts.svg", category: "navigation", mirrorInRtl: false },
  navLightHouseBuilding: { src: "/svgs/navigation/light/house-building.svg", category: "navigation", mirrorInRtl: false },
  navLightSettings: { src: "/svgs/navigation/light/screwdriver-wrench.svg", category: "navigation", mirrorInRtl: false },
  navLightUserBeardBolt: { src: "/svgs/navigation/light/user-beard-bolt.svg", category: "navigation", mirrorInRtl: false },
} as const satisfies Record<string, KoochIconDefinition>;

export type KoochIconName = keyof typeof koochIconRegistry;

export type KoochIconProps = Omit<KoochSvgIconProps, "src"> & {
  name: KoochIconName;
  animation?: "none" | "draw";
  animationDuration?: number;
};

export function KoochIcon({
  name,
  size = "lg",
  mirrorInRtl,
  animation = "none",
  animationDuration = 640,
  ...props
}: KoochIconProps) {
  const definition: KoochIconDefinition = koochIconRegistry[name];
  if (animation === "draw" && definition.src.startsWith("/svgs/navigation/light/")) {
    return <KoochAsyncDrawIcon {...props} src={definition.src} size={size}
      mirrorInRtl={mirrorInRtl ?? definition.mirrorInRtl ?? false} animationDuration={animationDuration} />;
  }
  return (
    <KoochSvgIcon
      {...props}
      src={definition.src}
      size={size}
      mirrorInRtl={mirrorInRtl ?? definition.mirrorInRtl ?? false}
    />
  );
}
