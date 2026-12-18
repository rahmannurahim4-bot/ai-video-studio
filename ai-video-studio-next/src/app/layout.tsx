import type { Metadata } from "next";
import "./globals.css";
import { StudioShell } from "@/components/studio-shell";

export const metadata: Metadata = { title: "AI VIDEO STUDIO — Studio Produksi", description: "Ruang kerja semiotomatis untuk merancang film AI dari ide hingga timeline." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id"><body>{children}</body></html>;
}
