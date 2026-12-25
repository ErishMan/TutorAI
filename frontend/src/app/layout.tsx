import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title:       "TutorAI — Socratic Programming Tutor",
  description: "A dynamic, personalised AI programming tutor powered by a local LLM.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Fonts: system stacks only (see globals.css) — no external requests,
            so the UI renders identically offline and under the strict CSP. */}
        {/* Theme initialiser — prevents flash of wrong theme */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=document.documentElement;var d=window.matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light';t.setAttribute('data-theme',d);}catch(e){}})();`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}