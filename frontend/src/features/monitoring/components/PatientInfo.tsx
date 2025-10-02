import { UserIcon, CalendarIcon, ClipboardIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
export const PatientInfo = () => {
  const { t } = useTranslation();
  // In a real application, this would come from a patient database
  const patientInfo = {
    id: "P12345678",
    name: "Светлана Иванова",
    age: 28,
    gestationalAge: "38w 2d",
    gravida: 2,
    para: 1,
    riskFactors: ["Previous Cesarean"],
    attending: "Др. Петров",
  };
  return (
    <div>
      <h3 className="text-lg font-bold mb-3">{t("patientInfo.title")}</h3>
      <div className="space-y-3">
        <div className="flex items-start">
          <UserIcon className="w-5 h-5 text-gray-500 mt-0.5 mr-2" />
          <div>
            <div className="font-medium">{patientInfo.name}</div>
            <div className="text-sm text-gray-500">
              {t("patientInfo.id")}: {patientInfo.id} • {t("patientInfo.age")}: {patientInfo.age}
            </div>
          </div>
        </div>
        <div className="flex items-start">
          <CalendarIcon className="w-5 h-5 text-gray-500 mt-0.5 mr-2" />
          <div>
            <div className="font-medium">{t("patientInfo.gestationalAge")}</div>
            <div className="text-sm text-gray-500">
              {patientInfo.gestationalAge} • G{patientInfo.gravida}P{patientInfo.para}
            </div>
          </div>
        </div>
        <div className="flex items-start">
          <ClipboardIcon className="w-5 h-5 text-gray-500 mt-0.5 mr-2" />
          <div>
            <div className="font-medium">{t("patientInfo.riskFactors")}</div>
            <div className="text-sm text-gray-500">
              {patientInfo.riskFactors.join(", ") || t("patientInfo.none")}
            </div>
          </div>
        </div>
        <div className="mt-3 pt-3 border-t">
          <div className="text-sm">
            {t("patientInfo.attending")}:{" "}
            <span className="font-medium">{patientInfo.attending}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
