import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { KoochIcon } from "@/components/KoochIcon";
import { KoochSvgIcon, type KoochSvgIconSize } from "@/components/KoochSvgIcon";

const css = readFileSync("components/KoochSvgIcon.module.css", "utf8");

describe("shared icon rendering contract", () => {
  it("preserves the two legacy default dimensions", () => {
    const { container } = render(<><KoochIcon name="calendar" /><KoochSvgIcon src="/svgs/calendar-2.svg" /></>);
    const icons = container.querySelectorAll("span");
    expect(icons[0].style.getPropertyValue("--kooch-icon-size")).toBe("1.5rem");
    expect(icons[1].style.getPropertyValue("--kooch-icon-size")).toBe("1rem");
    expect(icons[0].style.mask).toBe(icons[1].style.mask);
    expect(icons[0].className).toBe(icons[1].className);
  });

  it.each<[KoochSvgIconSize, string]>([
    ["xs", "0.75rem"], ["sm", "1rem"], ["md", "1.25rem"], ["lg", "1.5rem"], ["xl", "2rem"],
  ])("shares explicit %s sizing between both APIs", (size, dimension) => {
    const { container } = render(<><KoochIcon name="edit" size={size} /><KoochSvgIcon src="/svgs/edit.svg" size={size} /></>);
    for (const icon of container.querySelectorAll("span")) {
      expect(icon.style.getPropertyValue("--kooch-icon-size")).toBe(dimension);
      expect(icon.className).not.toMatch(/\b[hw]-\d/);
    }
  });

  it.each(["h-4 w-4", "size-14", "!h-24 !w-24", "h-7", "w-8 md:size-10", "h-[18px] w-[22px]"])(
    "preserves legacy sizing utilities without competing defaults: %s", (className) => {
      const { container } = render(<KoochIcon name="capacity" className={className} />);
      const icon = container.firstElementChild as HTMLElement;
      expect(icon.className).toContain(className);
      expect(icon.className).not.toContain("h-6");
      expect(icon.className).not.toContain("w-6");
      expect(icon.style.width).toBe("");
      expect(icon.style.height).toBe("");
      // Unlike competing Tailwind size classes, :where has zero specificity.
      expect(css).toMatch(/:where\(\.icon\)\s*\{\s*width: var\(--kooch-icon-size\);\s*height: var\(--kooch-icon-size\);\s*\}/);
    },
  );

  it("keeps currentColor masks, alpha assets and inline theme/dimension overrides", () => {
    const { container } = render(<KoochIcon name="warning" className="text-primary" style={{ width: 16, height: 18, backgroundColor: "var(--theme-warning)", transform: "rotate(10deg)" }} />);
    const icon = container.firstElementChild as HTMLElement;
    expect(icon.tagName).toBe("SPAN");
    expect(icon.childElementCount).toBe(0);
    expect(icon.className).toContain("bg-current");
    expect(icon.className).toContain("text-primary");
    expect(icon.style.mask).toBe('url("/svgs/alert.svg") center / contain no-repeat');
    expect(icon.style.width).toBe("16px");
    expect(icon.style.height).toBe("18px");
    expect(icon.style.backgroundColor).toBe("var(--theme-warning)");
    expect(icon.style.transform).toBe("rotate(10deg)");
  });

  it("preserves every semantic asset mapping", () => {
    const paths = {
      calendar: "calendar-2", edit: "edit", reset: "repeat-3", delete: "trash-alt",
      listl: "list-l", editl: "edit-l", deletel: "trash-alt-l", capacity: "bed-bunk",
      price: "tags", audit: "list", suspend: "ban", view: "eye", plus: "plus-circle",
      minus: "minus-circle", notification: "bell-l", logout: "left-from-bracket-l",
      account: "user-circle-l", menu: "sidebar-flip-l", close: "x-l", home: "house-l",
      messages: "message-l", dark: "moon-cloud-l", light: "sun-alt-l", search: "search-l",
      warning: "alert", info: "info", success: "success", error: "error",
    } as const;
    const { container } = render(<>{Object.entries(paths).map(([name]) => <KoochIcon key={name} name={name as keyof typeof paths} />)}</>);
    Object.values(paths).forEach((path, index) => {
      expect((container.children[index] as HTMLElement).style.mask).toContain(`/svgs/${path}.svg`);
    });
  });

  it("keeps unnamed and title-only icons decorative and non-focusable", () => {
    const { container } = render(<><KoochIcon name="edit" title="ویرایش" /><KoochSvgIcon src="/svgs/edit.svg" /></>);
    for (const icon of container.querySelectorAll("span")) {
      expect(icon.getAttribute("aria-hidden")).toBe("true");
      expect(icon.hasAttribute("role")).toBe(false);
      expect(icon.hasAttribute("tabindex")).toBe(false);
    }
    expect(container.firstElementChild?.getAttribute("title")).toBe("ویرایش");
  });

  it("exposes labeled icons consistently through both APIs", () => {
    render(<><KoochIcon name="edit" aria-label="ویرایش" /><span id="status-label">وضعیت</span><KoochSvgIcon src="/svgs/success.svg" aria-labelledby="status-label" /></>);
    expect(screen.getByRole("img", { name: "ویرایش" }).hasAttribute("aria-hidden")).toBe(false);
    expect(screen.getByRole("img", { name: "وضعیت" }).hasAttribute("aria-hidden")).toBe(false);
  });

  it("honors explicit native accessibility and span attributes", () => {
    const { container } = render(<KoochIcon name="edit" aria-label="ویرایش" aria-hidden="true" id="decorative" aria-describedby="hint" data-testid="icon" />);
    const icon = container.firstElementChild!;
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    expect(icon.hasAttribute("role")).toBe(false);
    expect(icon.id).toBe("decorative");
    expect(icon.getAttribute("aria-describedby")).toBe("hint");
    expect(icon.getAttribute("data-testid")).toBe("icon");
  });

  it("mirrors only on explicit opt-in and follows nearest RTL direction without replacing transforms", () => {
    const { container } = render(<div dir="rtl"><KoochIcon name="logout" /><KoochIcon name="logout" mirrorInRtl /><KoochSvgIcon src="/svgs/left-from-bracket-l.svg" mirrorInRtl dir="ltr" style={{ transform: "rotate(5deg)" }} /></div>);
    const icons = container.querySelectorAll("span");
    expect(icons[0].className).not.toContain("mirrorInRtl");
    expect(icons[1].className).toContain("mirrorInRtl");
    expect(icons[2].getAttribute("dir")).toBe("ltr");
    expect(icons[2].style.transform).toBe("rotate(5deg)");
    expect(css).toMatch(/\.mirrorInRtl:dir\(rtl\)\s*\{\s*scale: -1 1;\s*\}/);
    expect(css).not.toContain("[dir=");
    expect(container.innerHTML).not.toContain("mirrorinrtl=");
  });
});
