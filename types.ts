import { useState } from "react";
import { Phone, Compass, ArrowUpRight } from "lucide-react";

export default function Header() {
  const [logoError, setLogoError] = useState(false);

  return (
    <header className="border-b border-zinc-200 bg-white sticky top-0 z-50 transition-all duration-300 shadow-sm">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-24 items-center justify-between">
          {/* Logo & Brand from stepenice.hr */}
          <div className="flex items-center space-x-3">
            <a href="/" className="flex items-center">
              {!logoError ? (
                <img 
                  src="/api/proxy-image?style=logo" 
                  alt="Stepenice.hr Logo" 
                  className="h-14 sm:h-16 w-auto object-contain"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const target = e.currentTarget;
                    if (target.src.includes("/api/proxy-image?style=logo")) {
                      // Try original direct URL as fallback
                      target.src = "https://stepenice.hr/wp-content/uploads/2026/04/cropped-logo1.png.webp";
                    } else {
                      // Show textual logo
                      setLogoError(true);
                    }
                  }}
                />
              ) : (
                /* Fallback stylized text logo */
                <div className="flex flex-col">
                  <span className="font-display text-2xl font-black tracking-tight text-zinc-900 sm:text-3xl">
                    STEPENICE<span className="text-[#1d63b8]">.HR</span>
                  </span>
                  <span className="text-[8px] font-mono tracking-widest text-zinc-500 uppercase">
                    Uvijek stepenicu ispred konkurencije
                  </span>
                </div>
              )}
            </a>
          </div>

          {/* Navigation Links - Matching the screenshot exactly */}
          <nav className="hidden lg:flex items-center space-x-6 xl:space-x-8 text-xs font-bold uppercase tracking-widest text-zinc-700">
            <a href="#pocetna" className="hover:text-[#1d63b8] transition-colors py-2 border-b-2 border-transparent hover:border-[#1d63b8]">
              Početna
            </a>
            <a href="#vrste" className="text-[#1d63b8] transition-colors py-2 border-b-2 border-[#1d63b8]">
              Vrste Stepenica
            </a>
            <a href="#o-nama" className="hover:text-[#1d63b8] transition-colors py-2 border-b-2 border-transparent hover:border-[#1d63b8]">
              O Nama
            </a>
            <a href="#projekti" className="hover:text-[#1d63b8] transition-colors py-2 border-b-2 border-transparent hover:border-[#1d63b8]">
              Projekti
            </a>
            <a href="#vijesti" className="hover:text-[#1d63b8] transition-colors py-2 border-b-2 border-transparent hover:border-[#1d63b8]">
              Vijesti
            </a>
            <a href="#kontakt" className="hover:text-[#1d63b8] transition-colors py-2 border-b-2 border-transparent hover:border-[#1d63b8]">
              Kontakt
            </a>
          </nav>

          {/* Contact and CTA Action */}
          <div className="flex items-center space-x-4">
            <a 
              href="tel:+3851234567" 
              className="hidden md:flex items-center space-x-1.5 text-xs font-bold text-zinc-600 hover:text-[#1d63b8] transition"
            >
              <Phone className="h-4 w-4 text-[#1d63b8]" />
              <span>+385 (0)1 234 567</span>
            </a>
            
            <a 
              href="#kontakt"
              className="bg-[#1d63b8] hover:bg-[#154a8a] text-white font-bold uppercase tracking-widest px-5 py-3 sm:px-6 rounded text-[11px] sm:text-xs transition-all shadow-md active:scale-95 flex items-center gap-1.5"
            >
              <span>Zatražite Ponudu</span>
              <ArrowUpRight className="h-3.5 w-3.5 stroke-[2.5]" />
            </a>
          </div>
        </div>
      </div>
    </header>
  );
}
