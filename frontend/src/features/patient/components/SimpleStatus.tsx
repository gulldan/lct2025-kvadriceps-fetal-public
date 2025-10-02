import type React from "react";
import { ActivityIcon, MoonIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
interface SimpleStatusProps {
  status: "active" | "resting";
}
export const SimpleStatus: React.FC<SimpleStatusProps> = ({ status }) => {
  const { t } = useTranslation();
  return (
    <div
      className={`rounded-full px-4 py-2 flex items-center ${status === "active" ? "bg-green-100 text-green-800" : "bg-blue-100 text-blue-800"}`}
    >
      {status === "active" ? (
        <>
          <ActivityIcon className="w-5 h-5 mr-2" />
          <span className="font-medium">{t("patientView.babyActive")}</span>
        </>
      ) : (
        <>
          <MoonIcon className="w-5 h-5 mr-2" />
          <span className="font-medium">{t("patientView.babyResting")}</span>
        </>
      )}
    </div>
  );
};
