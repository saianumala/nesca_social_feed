import "./globals.css";

export const metadata = {
  title: "Topic feed | NESCA",
  description: "Find recent videos and posts on any topic.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
