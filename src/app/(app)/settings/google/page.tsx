import type { Metadata } from "next";
import { GoogleView } from "./google-view";

export const metadata: Metadata = { title: "Google" };

export default function GoogleSettingsPage() {
  return <GoogleView />;
}
