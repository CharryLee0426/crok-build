import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider, useToast } from "@/components/Toast";

/**
 * Toasts (components/Toast.tsx): notices are announced politely, errors as alerts; at most three show at once, and
 * each goes away on its own (errors stay longer). Fake timers make the timing exact.
 */

let show: ReturnType<typeof useToast>["show"];

function Probe() {
  show = useToast().show;
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  render(
    <ToastProvider>
      <Probe />
    </ToastProvider>,
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ToastProvider", () => {
  it("shows a notice as a status for 3.5 s", () => {
    act(() => show("Signed out 2 devices."));
    expect(screen.getByRole("status")).toHaveTextContent("Signed out 2 devices.");
    act(() => vi.advanceTimersByTime(3499));
    expect(screen.getByRole("status")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("shows an error as an alert for 6 s", () => {
    act(() => show("Couldn't stop: offline", "error"));
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't stop: offline");
    act(() => vi.advanceTimersByTime(5999));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the three newest", () => {
    act(() => {
      for (const text of ["one", "two", "three", "four"]) show(text);
    });
    expect(screen.getAllByRole("status").map((el) => el.textContent)).toEqual(["two", "three", "four"]);
  });

  it("removes each toast on its own schedule", () => {
    act(() => show("first"));
    act(() => vi.advanceTimersByTime(2000));
    act(() => show("second", "error"));
    act(() => vi.advanceTimersByTime(1500));
    expect(screen.queryByText("first")).not.toBeInTheDocument();
    expect(screen.getByText("second")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(4500));
    expect(screen.queryByText("second")).not.toBeInTheDocument();
  });

  it("is a no-op outside a provider", () => {
    let outside: ReturnType<typeof useToast>["show"] = () => {
      throw new Error("not set");
    };
    function Outside() {
      outside = useToast().show;
      return null;
    }
    render(<Outside />);
    expect(() => outside("nothing")).not.toThrow();
  });
});
