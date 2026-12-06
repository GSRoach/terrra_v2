import type { Metadata } from "next";
import EarthHome from "./earth-home";

export const metadata: Metadata = {
  title: "TERRA — The world is waiting.",
  description: "A living atlas of places worth discovering.",
};

export default function Home() {
  return <EarthHome />;
}
