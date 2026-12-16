import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { Button, type ReportFeedback, ReportIssueDialog } from "../../src/index.ts";

function Example({ submit }: { submit: (feedback: ReportFeedback) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open report</Button>
      <ReportIssueDialog
        open={open}
        onOpenChange={setOpen}
        subject="A step"
        error="Try again"
        onSubmit={async (value) => {
          submit(value);
          setOpen(false);
        }}
      />
    </>
  );
}
it("requires a reason and an Other note, submits trimmed values and restores focus", async () => {
  const submit = vi.fn();
  render(<Example submit={submit} />);
  const trigger = screen.getByRole("button", { name: "Open report" });
  trigger.focus();
  fireEvent.click(trigger);
  expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Incorrect" }));
  const send = screen.getByRole<HTMLButtonElement>("button", { name: "Send report" });
  expect(send.disabled).toBe(true);
  fireEvent.click(screen.getByRole("radio", { name: "Other" }));
  expect(send.disabled).toBe(true);
  fireEvent.change(screen.getByRole("textbox", { name: "Note" }), {
    target: { value: "  More detail  " },
  });
  expect(screen.getByText("1985 characters remaining")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toBe("Try again");
  fireEvent.click(send);
  expect(submit).toHaveBeenCalledWith({ reason: "other", note: "More detail" });
  await waitFor(() => expect(document.activeElement).toBe(trigger));
});
