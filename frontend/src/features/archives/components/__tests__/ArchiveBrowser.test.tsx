import { describe, expect, it } from "bun:test";
import { fireEvent } from "@testing-library/react";
import { ArchiveBrowser } from "../ArchiveBrowser";
import { renderWithI18n } from "../../../../test/utils";

describe("ArchiveBrowser", () => {
  it("prefills patient id and renders archive helpers", () => {
    const { getByLabelText, getByText, getByRole } = renderWithI18n(
      <ArchiveBrowser defaultPatientId="pat-neo-001" />,
    );

    const patientIdInput = getByLabelText("ID пациентки") as HTMLInputElement;
    expect(patientIdInput.value).toBe("pat-neo-001");

    expect(getByText("Подгрузите записи КТГ напрямую из МИС.")).toBeInTheDocument();
    expect(getByText("Для доступа к архивам требуются учетные данные МИС.")).toBeInTheDocument();

    fireEvent.click(getByRole("button", { name: "Загрузить данные" }));
    expect(getByRole("button", { name: "Загрузить данные" })).toBeInTheDocument();
  });
});
