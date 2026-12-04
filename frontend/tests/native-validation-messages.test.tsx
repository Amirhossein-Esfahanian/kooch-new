import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KoochInput, KoochSelect, KoochTextarea } from "@/components/KoochFormControls";

describe("shared native constraint messages", () => {
  it("keeps email constraints, localizes the browser error, and permits submission after correction", () => {
    const submit = vi.fn(event => event.preventDefault());
    render(<form onSubmit={submit}>
      <KoochInput aria-label="ایمیل" type="email" defaultValue="invalid-email" />
      <button type="submit">ثبت</button>
    </form>);
    const email = screen.getByLabelText<HTMLInputElement>("ایمیل");
    fireEvent.click(screen.getByText("ثبت"));
    expect(submit).not.toHaveBeenCalled();
    expect(email.validity.typeMismatch).toBe(true);
    expect(email.validationMessage).toBe("ایمیل واردشده معتبر نیست.");
    fireEvent.change(email, { target: { value: "valid@example.com" } });
    expect(email.checkValidity()).toBe(true);
    expect(email.validationMessage).toBe("");
    fireEvent.click(screen.getByText("ثبت"));
    expect(submit).toHaveBeenCalledOnce();
  });

  it("keeps optional email optional and preserves noValidate forms", () => {
    const submit = vi.fn(event => event.preventDefault());
    render(<form noValidate onSubmit={submit}>
      <KoochInput aria-label="ایمیل" type="email" />
      <button type="submit">ثبت</button>
    </form>);
    const email = screen.getByLabelText<HTMLInputElement>("ایمیل");
    expect(email.checkValidity()).toBe(true);
    fireEvent.change(email, { target: { value: "invalid-email" } });
    fireEvent.click(screen.getByText("ثبت"));
    expect(submit).toHaveBeenCalledOnce();
  });

  it("uses the same required message for inputs, selects and textareas", () => {
    render(<>
      <KoochInput aria-label="متن" required />
      <KoochSelect aria-label="گزینه" required defaultValue=""><option value="">انتخاب کنید</option><option value="one">یک</option></KoochSelect>
      <KoochTextarea aria-label="توضیح" required />
    </>);
    for (const label of ["متن", "گزینه", "توضیح"]) {
      const control = screen.getByLabelText<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(label);
      expect(control.checkValidity()).toBe(false);
      expect(control.validity.valueMissing).toBe(true);
      expect(control.validationMessage).toBe("این فیلد الزامی است.");
      fireEvent.change(control, { target: { value: label === "گزینه" ? "one" : "مقدار" } });
      expect(control.checkValidity()).toBe(true);
    }
  });

  it("preserves numeric and pattern constraints and formats their messages in Persian", () => {
    render(<>
      <KoochInput aria-label="تعداد" type="number" min="2" max="10" step="2" defaultValue="1" />
      <KoochInput aria-label="قالب" pattern="[0-9]{3}" defaultValue="abc" />
    </>);
    const count = screen.getByLabelText<HTMLInputElement>("تعداد");
    expect(count.checkValidity()).toBe(false);
    expect(count.validationMessage).toBe("مقدار باید حداقل ۲ باشد.");
    fireEvent.change(count, { target: { value: "12" } });
    expect(count.checkValidity()).toBe(false);
    expect(count.validationMessage).toBe("مقدار باید حداکثر ۱۰ باشد.");
    fireEvent.change(count, { target: { value: "3" } });
    expect(count.checkValidity()).toBe(false);
    expect(count.validity.stepMismatch).toBe(true);
    expect(count.validationMessage).toBe("مقدار واردشده با گام مجاز این فیلد سازگار نیست.");
    const pattern = screen.getByLabelText<HTMLInputElement>("قالب");
    expect(pattern.checkValidity()).toBe(false);
    expect(pattern.validationMessage).toBe("قالب مقدار واردشده معتبر نیست.");
  });

  it("clears its own message on controlled changes and native form reset", () => {
    const { rerender } = render(<KoochInput aria-label="ایمیل" type="email" value="bad" onChange={vi.fn()} />);
    const email = screen.getByLabelText<HTMLInputElement>("ایمیل");
    expect(email.checkValidity()).toBe(false);
    rerender(<KoochInput aria-label="ایمیل" type="email" value="valid@example.com" onChange={vi.fn()} />);
    expect(email.checkValidity()).toBe(true);
    rerender(<form><KoochInput aria-label="ایمیل" type="email" defaultValue="saved@example.com" /><button type="reset">بازنشانی</button></form>);
    const resetEmail = screen.getByLabelText<HTMLInputElement>("ایمیل");
    fireEvent.change(resetEmail, { target: { value: "bad" } });
    expect(resetEmail.checkValidity()).toBe(false);
    fireEvent.click(screen.getByText("بازنشانی"));
    expect(resetEmail.value).toBe("saved@example.com");
    expect(resetEmail.checkValidity()).toBe(true);
  });

  it("does not replace caller-owned errors or drop existing event handlers", () => {
    const invalid = vi.fn(event => event.currentTarget.setCustomValidity("پیام اختصاصی فرم"));
    const input = vi.fn();
    const change = vi.fn();
    render(<KoochInput aria-label="ایمیل" type="email" defaultValue="bad" onInvalid={invalid} onInput={input} onChange={change} />);
    const email = screen.getByLabelText<HTMLInputElement>("ایمیل");
    expect(email.checkValidity()).toBe(false);
    expect(invalid).toHaveBeenCalledOnce();
    expect(email.validationMessage).toBe("پیام اختصاصی فرم");
    fireEvent.input(email, { target: { value: "valid@example.com" } });
    expect(input).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledOnce();
    expect(email.validationMessage).toBe("پیام اختصاصی فرم");
  });

  it("does not retain an error after a form changes conditional constraints", () => {
    const { rerender } = render(<KoochInput aria-label="متن" required />);
    const input = screen.getByLabelText<HTMLInputElement>("متن");
    expect(input.checkValidity()).toBe(false);
    rerender(<KoochInput aria-label="متن" required={false} />);
    expect(input.checkValidity()).toBe(true);
    rerender(<KoochInput aria-label="متن" type="email" value="bad" onChange={vi.fn()} />);
    expect(input.checkValidity()).toBe(false);
    rerender(<KoochInput aria-label="متن" type="text" value="bad" onChange={vi.fn()} />);
    expect(input.checkValidity()).toBe(true);
  });
});
