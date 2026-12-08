import "./globals.css";

export const metadata = {
  title: "RoofScout",
  description:
    "For roofing contractors. Scan any US address or a whole neighborhood, score roofs with AI, and get ready to send leads.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
