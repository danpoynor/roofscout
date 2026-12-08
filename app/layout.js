import "./globals.css";

export const metadata = {
  title: "RoofScout",
  description:
    "Turn overhead imagery into roofing leads. Scan any US address, score the roof with AI, and hand ready to send leads to local contractors.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
