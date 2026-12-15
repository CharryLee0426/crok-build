import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Settings } from "@renderer/components/Settings";
import { bridge, useStore } from "@renderer/store/store";
import { seed, task } from "./setup";

function openSettings(tab = "general") {
  seed([task("t1", "Task")]);
  useStore.setState({ settingsOpen: true, settingsTab: tab });
  return render(<Settings />);
}

describe("Settings", () => {
  it("renders every tab", async () => {
    openSettings();
    for (const tab of ["general", "behavior", "accounts", "remote", "crok"]) {
      await userEvent.click(screen.getByTestId(`settings-tab-${tab}`));
      expect(useStore.getState().settingsTab).toBe(tab);
      expect(screen.getByTestId("settings")).toBeInTheDocument();
    }
  });

  it("saves the multiline preference through the bridge", async () => {
    openSettings("behavior");
    const toggle = await screen.findByTestId("multiline-toggle");
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await userEvent.click(toggle);
    expect(bridge().state.setPreferences).toHaveBeenCalledWith({ multiline: true });
    await waitFor(() => expect(useStore.getState().prefs.multiline).toBe(true));
  });

  it("switches the theme", async () => {
    openSettings("general");
    const select = await screen.findByTestId("theme-select");
    const values = [...(select as HTMLSelectElement).options].map((o) => o.value);
    expect(values).toContain("auto");
    const other = values.find((v) => v !== "auto")!;
    await userEvent.selectOptions(select, other);
    await waitFor(() => expect(useStore.getState().prefs.theme).toBe(other));
  });

  it("offers the app's languages", async () => {
    openSettings("general");
    const select = await screen.findByTestId("language-select");
    expect((select as HTMLSelectElement).options.length).toBeGreaterThan(5);
  });

  it("lists the sign-in providers on Accounts", async () => {
    openSettings("accounts");
    await waitFor(() => expect(screen.getAllByTestId("provider-row").length).toBeGreaterThan(0));
  });

  it("shows the runtime it found on the Crok tab", async () => {
    useStore.setState({ harness: { path: "C:\\crok\\crok.exe", source: "bundled" } });
    openSettings("crok");
    expect(await screen.findByTestId("runtime")).toHaveTextContent("crok.exe");
  });

  it("closes with Escape and the close button", async () => {
    openSettings();
    await userEvent.keyboard("{Escape}");
    expect(useStore.getState().settingsOpen).toBe(false);
    useStore.setState({ settingsOpen: true });
    await userEvent.click(screen.getByTestId("close-settings"));
    expect(useStore.getState().settingsOpen).toBe(false);
  });
});
