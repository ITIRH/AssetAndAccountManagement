import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import Navbar from "@/components/Navbar";
import PasswordGate from "@/components/PasswordGate";
import ApamaDailyAutoTrigger from "@/components/ApamaDailyAutoTrigger";
import ToastViewport from "@/components/ToastProvider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "UNDP Asset Management | IRH ICT Unit",
  description: "IT Asset Management - UNDP Istanbul Regional Hub ICT Unit",
  icons: {
    icon: "/favicon.ico",
  }
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem('irh_theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark');}}catch(e){}(function(){var KEY='irh_hydrate_reload_ts';function tryReload(){try{var last=Number(sessionStorage.getItem(KEY)||'0');if(Date.now()-last>15000){sessionStorage.setItem(KEY,String(Date.now()));window.location.reload();return true;}}catch(e){}return false;}window.addEventListener('error',function(ev){var el=ev&&ev.target;if(!window.__IRH_APP_MOUNTED__&&el&&el.tagName==='SCRIPT'&&el.src&&el.src.indexOf('/_next/static/')!==-1){tryReload();}},true);setTimeout(function(){if(!window.__IRH_APP_MOUNTED__&&document.getElementById('irh-gate-spinner')){if(!tryReload()){var btn=document.getElementById('irh-gate-reload');if(btn)btn.style.display='inline-flex';}}},5000);})();`
          }}
        />
      </head>
      <body className="min-h-full flex flex-col bg-slate-50/50 text-slate-900 font-sans transition-colors">
        <PasswordGate>
          <ApamaDailyAutoTrigger />
          <ToastViewport />
          <Navbar />
          <main className="flex-1">
            {children}
          </main>
          <footer className="border-t border-slate-200 bg-white py-4 text-xs text-slate-400 print:hidden">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2">
              <p>UNDP Istanbul Regional Hub - ICT Unit</p>
              <p>Mehmet Cubukcuoglu, Fatih Yavuz, Ugur Salci</p>
            </div>
          </footer>
        </PasswordGate>
      </body>
    </html>
  );
}
