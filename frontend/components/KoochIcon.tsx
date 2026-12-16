import { KoochSvgIcon, type KoochSvgIconProps } from "./KoochSvgIcon";

const koochIcons = {
  calendar: "/svgs/calendar-2.svg",
  edit: "/svgs/edit.svg",
  reset: "/svgs/repeat-3.svg",
  delete: "/svgs/trash-alt.svg",
  listl: "/svgs/list-l.svg",
  editl: "/svgs/edit-l.svg",
  deletel: "/svgs/trash-alt-l.svg",
  capacity: "/svgs/bed-bunk.svg",
  price: "/svgs/tags.svg",
  audit: "/svgs/list.svg",
  suspend: "/svgs/ban.svg",
  view: "/svgs/eye.svg",
  plus: "/svgs/plus-circle.svg",
  minus: "/svgs/minus-circle.svg",
  notification: "/svgs/bell-l.svg",
  logout: "/svgs/left-from-bracket-l.svg",
  account: "/svgs/user-circle-l.svg",
  menu: "/svgs/sidebar-flip-l.svg",
  close: "/svgs/x-l.svg",
  home: "/svgs/house-l.svg",
  messages: "/svgs/message-l.svg",
  dark: "/svgs/moon-cloud-l.svg",
  light: "/svgs/sun-alt-l.svg",
  search: "/svgs/search-l.svg",
  warning: "/svgs/alert.svg",
  info: "/svgs/info.svg",
  success: "/svgs/success.svg",
  error: "/svgs/error.svg",
} as const;

export type KoochIconName = keyof typeof koochIcons;

export type KoochIconProps = Omit<KoochSvgIconProps, "src"> & {
  name: KoochIconName;
};

export function KoochIcon({
  name,
  size = "lg",
  ...props
}: KoochIconProps) {
  return <KoochSvgIcon {...props} src={koochIcons[name]} size={size} />;
}
