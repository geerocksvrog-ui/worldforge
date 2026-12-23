
import "./globals.css";

export const metadata = {
  title: "WorldForge — Planetary History Simulator",
  description: "Build and simulate an evolving world.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
