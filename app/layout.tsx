import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "@/components/Providers";

export const metadata: Metadata = {
  title: "ClickUp",
  description: "Converged ClickUp 4.0 Workspace",
};

const THEME_PREHYDRATION_SCRIPT = `(function(){try{var r=document.documentElement;var m=localStorage.getItem("cu_theme_mode");if(m==="dark"){r.classList.add("dark");}else{r.classList.remove("dark");}var a=localStorage.getItem("cu_theme_accent");if(a){r.setAttribute("data-accent",a);}var c=localStorage.getItem("cu_theme_contrast");if(c==="high"){r.setAttribute("data-contrast","high");}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{ __html: THEME_PREHYDRATION_SCRIPT }}
        />
      </head>
      <body className="bg-cu-page text-cu-text antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
