import type React from "react";
import { useEffect, useState } from "react";
interface PixelBabyProps {
  heartRate: number;
  status: "active" | "resting";
}
export const PixelBaby: React.FC<PixelBabyProps> = ({ heartRate, status }) => {
  const [pulse, setPulse] = useState(false);
  // Create a pulsing effect based on heart rate
  useEffect(() => {
    const interval = setInterval(
      () => {
        setPulse((prev) => !prev);
      },
      (60 / heartRate) * 1000,
    ); // Convert bpm to milliseconds
    return () => clearInterval(interval);
  }, [heartRate]);
  return (
    <div
      className={`w-32 h-32 flex items-center justify-center rounded-full ${pulse ? "bg-blue-100" : "bg-blue-50"} transition-all duration-300`}
    >
      <div
        className={`w-24 h-24 rounded-full bg-blue-500 flex items-center justify-center ${pulse ? "scale-105" : "scale-100"} transition-all duration-300`}
      >
        <div className="text-white text-4xl">{status === "active" ? "😊" : "😴"}</div>
      </div>
    </div>
  );
};
