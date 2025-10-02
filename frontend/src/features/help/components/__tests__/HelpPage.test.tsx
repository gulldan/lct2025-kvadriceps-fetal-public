import { describe, expect, it } from "bun:test";
import { fireEvent } from "@testing-library/react";

import { HelpPage } from "../HelpPage";
import { renderWithI18n } from "../../../../test/utils";

describe("HelpPage", () => {
  it("renders interactive legend, quick actions, and standards", () => {
    const { getByRole, getByText, getAllByRole } = renderWithI18n(
      <HelpPage version="0.0.1" commitHash="abcdef" />,
    );

    expect(getByText("Справка по интерфейсу")).toBeInTheDocument();
    expect(getByText("Легенда мониторинга")).toBeInTheDocument();
    expect(
      getByText(
        "Когда датчик теряет контакт, кривая ставится на паузу до появления достоверного ЧСС. Проверьте положение датчика или добавьте гель.",
      ),
    ).toBeInTheDocument();

    fireEvent.click(getByRole("button", { name: "Пики схваток" }));
    expect(
      getByText(
        "Оранжевые вершины обозначают обнаруженные схватки; затенённая база помогает свериться с сеткой ленты.",
      ),
    ).toBeInTheDocument();

    expect(getByText("Быстрые действия")).toBeInTheDocument();
    expect(getByText("Как распечатать")).toBeInTheDocument();
    expect(getByText("Откройте меню действий и выберите «Печать ленты»."))
      .toBeInTheDocument();
    expect(getByText("Как квитировать уведомление")).toBeInTheDocument();
    expect(getByText("Как поставить метку")).toBeInTheDocument();

    expect(getByText("Версии сборки")).toBeInTheDocument();
    expect(getByText("UI 0.0.1")).toBeInTheDocument();
    expect(getByText("Сборка abcdef")).toBeInTheDocument();

    expect(getByText("Принятые стандарты")).toBeInTheDocument();
    expect(getByText("Клинические руководства")).toBeInTheDocument();
    expect(getByText("FIGO Intrapartum Fetal Monitoring (2015)"))
      .toBeInTheDocument();

    const hl7Link = getByRole("link", { name: "HL7 FHIR R4 базовые профили" });
    expect(hl7Link).toHaveAttribute("href", "https://hl7.org/fhir/R4/");
    expect(getAllByRole("link")).toHaveLength(9);
  });
});
