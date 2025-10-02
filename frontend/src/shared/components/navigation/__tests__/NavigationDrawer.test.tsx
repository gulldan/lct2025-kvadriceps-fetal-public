import { describe, expect, it } from "bun:test";
import { fireEvent } from "@testing-library/react";
import { NavigationDrawer } from "../NavigationDrawer";
import type { AppNavigationItem, AppView } from "../../../../app/types/navigation";
import { renderWithI18n } from "../../../../test/utils";

describe("NavigationDrawer", () => {
  it("renders patient profile and navigation items", async () => {
    const items: AppNavigationItem[] = [
      {
        id: "dashboard",
        label: "Мониторинг",
        description: "Онлайн-кардиотокография",
        icon: <span>🏠</span>,
        mode: "clinical",
      },
      {
        id: "settings",
        label: "Настройки",
        description: "Параметры отображения",
        icon: <span>⚙️</span>,
        mode: "clinical",
      },
    ];
    const selections: AppView[] = [];

    const { getByText, getByRole } = renderWithI18n(
      <NavigationDrawer
        open
        items={items}
        activeItem="dashboard"
        onSelect={(view) => selections.push(view)}
        onClose={() => selections.push("help")}
        profile={{
          name: "Светлана Иванова",
          identifier: "ID пациентки: pat-001",
          details: "Гестационный срок 38 нед.",
          location: "Палата LDR 3",
        }}
      />,
    );

    expect(getByText("Светлана Иванова")).toBeInTheDocument();
    expect(getByText("ID пациентки: pat-001")).toBeInTheDocument();
    expect(getByText(/Гестационный срок/)).toBeInTheDocument();
    expect(getByText("Палата LDR 3")).toBeInTheDocument();

    expect(getByRole("button", { name: /Мониторинг/ })).toBeInTheDocument();
    expect(getByRole("button", { name: /Настройки/ })).toBeInTheDocument();

    fireEvent.click(getByRole("button", { name: /Настройки/ }));

    expect(selections).toContain("settings");
    expect(selections).toContain("help");
  });
});
