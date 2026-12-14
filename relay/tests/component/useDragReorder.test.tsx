import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDragReorder } from "@/components/useDragReorder";
import type { DragScope } from "@/components/useDragReorder";

/**
 * Drag to reorder (components/useDragReorder.ts) on a three-row list laid out by hand (jsdom has no layout): a mouse
 * drag past its slop, the drop position from the pointer, the marker line, Escape and pointercancel, the click after a
 * drag being swallowed, touch rows waiting for a long press while a moving finger scrolls, and handles starting at once.
 * Animation frames are run by the test so each step is deterministic.
 */

const ROW = 40;
const IDS = ["a", "b", "c"];
let frames: FrameRequestCallback[] = [];

function runFrame() {
  const pending = frames;
  frames = [];
  for (const frame of pending) frame(0);
}

beforeEach(() => {
  // Timers are faked so the click blocker a drag leaves (400 ms) is gone before the next test.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.push(cb);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  // Rows are 40 px tall, stacked from y = 0; the list is far taller than the pointer travels (no edge scrolling).
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const index = IDS.indexOf(this.dataset.id ?? "");
    if (index >= 0) return DOMRect.fromRect({ x: 0, y: index * ROW, width: 300, height: ROW });
    if (this.dataset.role === "scroller") return DOMRect.fromRect({ x: 0, y: -1000, width: 300, height: 3000 });
    return DOMRect.fromRect({ x: 0, y: 0, width: 300, height: IDS.length * ROW });
  });
});

afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.classList.remove("reordering");
});

function List({ onDrop, handle = false, onActive }: { onDrop: (scope: DragScope, ids: string[]) => void; handle?: boolean; onActive?: (id: string | null) => void }) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLDivElement>(null);
  const { active, begin } = useDragReorder({ scrollerRef, contentRef, indicatorRef, onDrop });
  onActive?.(active?.id ?? null);
  const element = (id: string) => contentRef.current?.querySelector<HTMLElement>(`[data-id="${id}"]`) ?? null;
  return (
    <div ref={scrollerRef} data-role="scroller">
      <div ref={contentRef}>
        <div ref={indicatorRef} data-testid="indicator" style={{ display: "none" }} />
        {IDS.map((id) => (
          <a
            key={id}
            href={`#${id}`}
            data-id={id}
            data-testid={`row-${id}`}
            data-active={active?.id === id ? "true" : undefined}
            onPointerDown={(e) => begin(e, { scope: { level: "session", projectKey: "p" }, id, ids: IDS, element, handle })}
          >
            {id}
          </a>
        ))}
      </div>
    </div>
  );
}

const down = (id: string, init: Partial<PointerEventInit> & { pointerType?: string } = {}) =>
  fireEvent.pointerDown(screen.getByTestId(`row-${id}`), { pointerId: 1, pointerType: "mouse", button: 0, clientX: 10, clientY: 20, ...init });
const move = (clientY: number, init: Partial<PointerEventInit> = {}) =>
  act(() => {
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 10, clientY, ...init });
  });
const up = () =>
  act(() => {
    fireEvent.pointerUp(window, { pointerId: 1 });
  });

describe("useDragReorder with a mouse", () => {
  it("moves a row down and reports the new order", () => {
    const onDrop = vi.fn();
    render(<List onDrop={onDrop} />);
    down("a");
    move(24);
    expect(screen.getByTestId("row-a")).not.toHaveAttribute("data-active");

    move(30);
    expect(screen.getByTestId("row-a")).toHaveAttribute("data-active", "true");
    expect(document.documentElement).toHaveClass("reordering");

    move(100);
    act(runFrame);
    // The row follows the pointer (grabbed 20 px below its top), held inside the list.
    expect(screen.getByTestId("row-a").style.transform).toBe("translateY(80px)");
    const line = screen.getByTestId("indicator");
    expect(line.style.display).toBe("block");

    up();
    expect(onDrop).toHaveBeenCalledWith({ level: "session", projectKey: "p" }, ["b", "a", "c"]);
    expect(screen.getByTestId("row-a").style.transform).toBe("");
    expect(line.style.display).toBe("none");
    expect(document.documentElement).not.toHaveClass("reordering");
    expect(screen.getByTestId("row-a")).not.toHaveAttribute("data-active");
  });

  it("drops a row at the end of a list of equal rows", () => {
    // Regression: the slot was taken from the clamped row, whose middle can only reach the last row's middle.
    const onDrop = vi.fn();
    render(<List onDrop={onDrop} />);
    down("a");
    move(400);
    act(runFrame);
    expect(screen.getByTestId("row-a").style.transform).toBe("translateY(80px)");
    up();
    expect(onDrop).toHaveBeenCalledWith(expect.anything(), ["b", "c", "a"]);
  });

  it("moves a row up to the top", () => {
    const onDrop = vi.fn();
    render(<List onDrop={onDrop} />);
    down("c", { clientY: 100 });
    move(90);
    move(-50);
    act(runFrame);
    expect(screen.getByTestId("row-c").style.transform).toBe("translateY(-80px)");
    up();
    expect(onDrop).toHaveBeenCalledWith(expect.anything(), ["c", "a", "b"]);
  });

  it("reports nothing for a drop where it started", () => {
    const onDrop = vi.fn();
    render(<List onDrop={onDrop} />);
    down("b", { clientY: 60 });
    move(70);
    act(runFrame);
    expect(screen.getByTestId("indicator").style.display).toBe("none");
    up();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("swallows the click that ends a drag, but not a plain click", () => {
    const onDrop = vi.fn();
    const clicks = vi.fn();
    render(<List onDrop={onDrop} />);
    screen.getByTestId("row-a").addEventListener("click", clicks);

    down("a");
    up();
    fireEvent.click(screen.getByTestId("row-a"));
    expect(clicks).toHaveBeenCalledTimes(1);

    down("a");
    move(100);
    act(runFrame);
    up();
    fireEvent.click(screen.getByTestId("row-a"));
    expect(clicks).toHaveBeenCalledTimes(1);
  });

  it("cancels on Escape and on pointercancel", () => {
    const onDrop = vi.fn();
    render(<List onDrop={onDrop} />);
    down("a");
    move(100);
    act(runFrame);
    act(() => {
      fireEvent.keyDown(window, { key: "Escape" });
    });
    expect(screen.getByTestId("row-a")).not.toHaveAttribute("data-active");
    up();
    expect(onDrop).not.toHaveBeenCalled();

    down("a");
    move(100);
    act(() => {
      fireEvent.pointerCancel(window, { pointerId: 1 });
    });
    expect(screen.getByTestId("row-a")).not.toHaveAttribute("data-active");
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("ignores other buttons and other pointers", () => {
    const onDrop = vi.fn();
    render(<List onDrop={onDrop} />);
    down("a", { button: 2 });
    move(100);
    expect(screen.getByTestId("row-a")).not.toHaveAttribute("data-active");

    down("a");
    move(100, { pointerId: 7 });
    expect(screen.getByTestId("row-a")).not.toHaveAttribute("data-active");
    up();
  });

  it("starts a handle drag after a smaller move", () => {
    render(<List onDrop={() => {}} handle />);
    down("a");
    move(24);
    expect(screen.getByTestId("row-a")).toHaveAttribute("data-active", "true");
    up();
  });
});

describe("useDragReorder on a touch screen", () => {
  it("starts a row drag after a long press", () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
    const onDrop = vi.fn();
    render(<List onDrop={onDrop} />);
    down("a", { pointerType: "touch" });
    act(() => vi.advanceTimersByTime(349));
    expect(screen.getByTestId("row-a")).not.toHaveAttribute("data-active");
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByTestId("row-a")).toHaveAttribute("data-active", "true");
    expect(vibrate).toHaveBeenCalledWith(8);
    move(120);
    act(runFrame);
    up();
    expect(onDrop).toHaveBeenCalledWith(expect.anything(), ["b", "c", "a"]);
  });

  it("lets a finger that moves first scroll instead", () => {
    render(<List onDrop={() => {}} />);
    down("a", { pointerType: "touch" });
    move(40);
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByTestId("row-a")).not.toHaveAttribute("data-active");
  });

  it("blocks the list's scrolling only while dragging", () => {
    const { container } = render(<List onDrop={() => {}} />);
    const scroller = container.querySelector("[data-role=scroller]") as HTMLElement;
    const touch = () => {
      const event = new Event("touchmove", { cancelable: true });
      scroller.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(touch()).toBe(false);
    down("a", { pointerType: "touch" });
    act(() => vi.advanceTimersByTime(350));
    expect(touch()).toBe(true);
    up();
    expect(touch()).toBe(false);
  });
});

describe("useDragReorder edge cases", () => {
  it("does nothing for a one-item list or an unknown id", () => {
    function Single() {
      const scrollerRef = useRef<HTMLDivElement>(null);
      const contentRef = useRef<HTMLDivElement>(null);
      const indicatorRef = useRef<HTMLDivElement>(null);
      const { active, begin } = useDragReorder({ scrollerRef, contentRef, indicatorRef, onDrop: () => {} });
      return (
        <div ref={scrollerRef}>
          <div ref={contentRef}>
            <div ref={indicatorRef} />
            <span
              data-testid="only"
              data-active={active ? "true" : undefined}
              onPointerDown={(e) => begin(e, { scope: { level: "project" }, id: "x", ids: ["x"], element: () => null, handle: true })}
            />
            <span
              data-testid="stray"
              onPointerDown={(e) => begin(e, { scope: { level: "project" }, id: "z", ids: ["x", "y"], element: () => null, handle: true })}
            />
          </div>
        </div>
      );
    }
    render(<Single />);
    fireEvent.pointerDown(screen.getByTestId("only"), { pointerId: 1, pointerType: "mouse", button: 0, clientY: 0 });
    move(50);
    expect(screen.getByTestId("only")).not.toHaveAttribute("data-active");
    fireEvent.pointerDown(screen.getByTestId("stray"), { pointerId: 1, pointerType: "mouse", button: 0, clientY: 0 });
    move(50);
    expect(screen.getByTestId("only")).not.toHaveAttribute("data-active");
  });

  it("cleans up when unmounted mid-drag", () => {
    const { unmount } = render(<List onDrop={() => {}} />);
    down("a");
    move(100);
    expect(document.documentElement).toHaveClass("reordering");
    unmount();
    expect(document.documentElement).not.toHaveClass("reordering");
  });
});
