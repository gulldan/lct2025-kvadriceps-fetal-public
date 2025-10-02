import { describe, expect, it } from "bun:test";
import { fireEvent, within } from "@testing-library/react";
import { Header } from "../Header";
import type { NotificationItem } from "../../../types";
import { renderWithI18n } from "../../../../test/utils";

describe("Header notifications", () => {
  const notifications: NotificationItem[] = [
    {
      id: "loss",
      severity: "critical",
      title: "Потеря контакта с датчиком ЧСС плода",
      description: "Проверьте положение датчика на животе и добавьте гель.",
      timestamp: "2 мин назад",
    },
    {
      id: "sqi",
      severity: "warning",
      title: "Снижение качества сигнала",
      description: "SQI ниже допустимого уровня более 30 секунд.",
      timestamp: "5 мин назад",
    },
    {
      id: "paper",
      severity: "info",
      title: "Заканчивается бумага",
      description: "Замените ленту, чтобы запись не прервалась.",
      timestamp: "Только что",
    },
  ];

  it("opens the notifications panel and renders notification content", () => {
    const { getByRole, getByText, queryByRole } = renderWithI18n(
      <Header
        mode="clinical"
        title="ФетальКер Монитор"
        subtitle="Мониторинг"
        onToggleMenu={() => undefined}
        menuOpen={false}
        notifications={notifications}
      />,
    );

    const notificationsButton = getByRole("button", { name: /Просмотреть уведомления/i });
    expect(within(notificationsButton).getByText(String(notifications.length))).toBeInTheDocument();
    expect(queryByRole("dialog", { name: /Уведомления/i })).not.toBeInTheDocument();

    fireEvent.click(notificationsButton);

    expect(getByRole("dialog", { name: /Уведомления/i })).toBeInTheDocument();
    expect(getByText("3 уведомления", { selector: "p" })).toBeInTheDocument();
    expect(getByText(notifications[0].title)).toBeInTheDocument();
    expect(getByText(notifications[1].description)).toBeInTheDocument();
    expect(getByText("Критично")).toBeInTheDocument();
    expect(getByText("Только что")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });

    expect(queryByRole("dialog", { name: /Уведомления/i })).not.toBeInTheDocument();
  });
});
